using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;

[assembly: AssemblyTitle("Atlas-Setup")]
[assembly: AssemblyDescription("Installateur officiel de A.T.L.A.S. (MVP Test Windows)")]
[assembly: AssemblyCompany("Exauce Jackson L.")]
[assembly: AssemblyProduct("A.T.L.A.S.")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class AtlasSetupBootstrapper
{
  private static int Main(string[] args)
  {
    try
    {
      Console.OutputEncoding = Encoding.UTF8;
      Console.InputEncoding = Encoding.UTF8;
    }
    catch { }

    Console.Title = "Installation de A.T.L.A.S. (Exauce Jackson L.)";

    if (args.Length >= 2 && args[0] == "--extract-only")
    {
      ExtractPayload(args[1]);
      return 0;
    }

    string tempRoot = Path.Combine(Path.GetTempPath(), "atlas-setup-" + Guid.NewGuid().ToString("N"));
    try
    {
      Console.WriteLine();
      Console.WriteLine("  [A.T.L.A.S.] Preparation de l'installateur...");
      ExtractPayload(tempRoot);

      string scriptPath = Path.Combine(tempRoot, "Atlas-MVP-Setup", "installer", "Install-Atlas.ps1");
      if (!File.Exists(scriptPath))
      {
        scriptPath = Path.Combine(tempRoot, "installer", "Install-Atlas.ps1");
      }
      if (!File.Exists(scriptPath))
      {
        throw new FileNotFoundException("Script d'installation introuvable dans le paquet.", scriptPath);
      }

      var psi = new ProcessStartInfo
      {
        FileName = "powershell.exe",
        Arguments = "-NoProfile -ExecutionPolicy Bypass -File \"" + scriptPath + "\"",
        UseShellExecute = false,
      };
      using (var proc = Process.Start(psi))
      {
        if (proc == null) throw new InvalidOperationException("Impossible de demarrer PowerShell.");
        proc.WaitForExit();
        if (proc.ExitCode != 0)
        {
          Console.WriteLine();
          Console.WriteLine("  L'installation a ete interrompue (code " + proc.ExitCode + ").");
          Console.Write("  Appuyez sur Entree pour fermer...");
          Console.ReadLine();
        }
        return proc.ExitCode;
      }
    }
    catch (Exception ex)
    {
      Console.WriteLine();
      Console.WriteLine("  [Erreur] " + ex.Message);
      Console.Write("  Appuyez sur Entree pour fermer...");
      Console.ReadLine();
      return 1;
    }
    finally
    {
      try
      {
        if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
      }
      catch { }
    }
  }

  private static void ExtractPayload(string targetDir)
  {
    Directory.CreateDirectory(targetDir);
    string zipPath = Path.Combine(targetDir, "payload.zip");
    var asm = Assembly.GetExecutingAssembly();
    using (var resStream = asm.GetManifestResourceStream("AtlasMvpZip"))
    {
      if (resStream == null)
      {
        throw new InvalidOperationException("Ressource AtlasMvpZip absente de l'executable.");
      }
      using (var fs = File.Create(zipPath))
      {
        resStream.CopyTo(fs);
      }
    }
    ZipFile.ExtractToDirectory(zipPath, targetDir);
    File.Delete(zipPath);
  }
}
